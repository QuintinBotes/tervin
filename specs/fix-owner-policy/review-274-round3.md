# #274, review round 3, the last (2026-12-10)

`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, recorded as written.

At `333ada9a`, I found no rating decrease relative to `689af73b` and no allow rule, grant, or deny rule that lets more through. Three prompt-bearing forms still trace to Low. One of them was High in round 2.

### Findings

| Priority and origin | Concrete input and traced result |
|---|---|
| **P1 · Pre-existing at baseline, reintroduced since round 2** | `codex resume --last -- '- summarize the changes'` is **Low → Low** against the baseline. With a previous session, Codex takes the argument after `--` as the prompt. The new `resume` exception returns early because every argument after `resume` starts with `-`, including the prompt itself. Round 2 rated this High. The existing positive test uses `carry on`, so it misses the distinction. [Resume exception](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:284) · [Codex’s argument handling](https://github.com/openai/codex/blob/main/codex-rs/cli/src/main.rs#L2554-L2563) |
| **P1 · Pre-existing** | `cat turn.msp \| muse attach --stdio 01a1e54f-de54-7822-bb27-4ede858e0163` is **Low → Low** when the file contains a valid Muse protocol exchange carrying a prompt. Installed `muse attach --stdio --help` says this form bridges stdin to the session host and can start the host. The classifier already sees the direct pipe, but the quiet `attach` entry returns before the pipe check. [Muse entry](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:138) · [Check order](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:264) |
| **P1 · Pre-existing** | `aider --commit --commit-prompt 'Summarize the changes'` is **Low → Low**. In a repository with pending changes, Aider uses the supplied text as the model prompt for generating the commit message. Neither option matches the Aider table. This prompt is supplied directly on the command line. [Aider table](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:235) · [Aider option reference](https://aider.chat/docs/config/options#--commit-prompt-prompt) · [Prompt construction](https://github.com/Aider-AI/aider/blob/main/aider/repo.py#L296-L305) |
| **P2 · Introduced** | `claude --resume 'release planning'` and `codex app .` both go **Low → High**. Claude’s installed help accepts a session name. The space in that name makes `plain()` reject it as an option value, so the scan counts it as a prompt. `codex app --help` identifies `.` as the workspace to open in the desktop app. The scan counts `app` itself as a prompt. Both are ordinary ways to return to work, so the extra confirmation can recur on every launch. [Value scan](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:307) · [Codex table](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:98) |

### Round 2 disposition

| Round 2 finding | Round 3 result |
|---|---|
| `claude config`, `aider -vm hello`, and a pipe into `claude-agent-acp --help` stayed Low | **All three fixed.** Each now produces the agent-prompt reason. |
| `claude --add-dir src docs` asked | **Fixed.** Both directory values are consumed. |
| `codex resume --last --all` and `codex exec resume --help` asked | **Both fixed.** Each is Low. The first fix introduced the separate dashed-prompt regression above. |
| `muse --worktree existing` and `muse exec --list-models` asked | **Behavior still stands, P3.** Both go Low → High. I agree with the plan’s judgment for these less routine forms. One unnecessary confirmation is a reasonable cost when the table cannot establish whether a prompt is present. |
| `cat notes.md \| sh -c 'claude'` and `AIDER_MESSAGE=hello aider` stayed Low | **Both still stand, pre-existing and explicitly deferred.** The nested shell reading loses the incoming pipe. The agent predicate does not read the environment assignment. |

**Policy and wrappers.** The change appends one High finding. Each reading takes its maximum, and the legacy floor remains in force. Denials, forced approvals, exact-action grants, and covering allow rules retain their matching and precedence. Env prefixes, full paths, `sh -c`, and direct pipes use the existing segment expansion. All five named controls remain Low, including bare `claude` and `tervin route preview`. [Rating aggregation](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/classify.rs:2009) · [Policy order](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/policy.rs:614)

**Tests and docs.** The four new rules-engine tests and the registry test passed from the existing test binaries, including the 22,214-line corpus check. Removing the finding would fail the positive tests, which now require its reason. Changing its level to Critical would still satisfy the new assertions. The registry-coverage wording in Part 1 is now accurate. The guides still promise that interactive starts without prompts stay quiet, and the architecture guide says an unknown form asks. The traced cases above show where both promises exceed the code. [Classifier assertions](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/classify.rs:4470) · [Agent guide](/Users/quintinbotes/projects/tervin-fix-owner-policy/docs/AGENTS.md:59) · [Architecture guide](/Users/quintinbotes/projects/tervin-fix-owner-policy/docs/ARCHITECTURE.md:845)

I ran only `--help` on Claude, Codex, and Muse. No prompt was sent. Lint and typecheck passed. The read-only checkout blocked a fresh Cargo test run at its build lock and Vitest at its temporary config file.

**NO-GO**
