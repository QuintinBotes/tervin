# Research: Agent Skills (T001, T002)

Read on **2026-11-19** from the primary sources named beside each claim, by fetching the page's
Markdown with `curl` (each site serves `<page>.md`). Observations name the binary, its version and
the exact request. Nothing below is from memory; where a question had no answer on the page, the
answer here is "not confirmed".

## T001: the format

Source: <https://agentskills.io/specification> (`specification.md`), read 2026-11-19. Client
guidance from <https://agentskills.io/client-implementation/adding-skills-support> (`.md`), read
2026-11-19.

| Question | Answer, as the page writes it |
|---|---|
| What a skill is | "A skill is a directory containing, at minimum, a `SKILL.md` file", with optional `scripts/`, `references/`, `assets/` and "Any additional files or directories". |
| Frontmatter | "The `SKILL.md` file must contain YAML frontmatter followed by Markdown content." |
| `name` | Required. "Must be 1-64 characters"; "May only contain unicode lowercase alphanumeric characters (`a-z`, `0-9`) and hyphens (`-`)"; "Must not start or end with a hyphen"; "Must not contain consecutive hyphens (`--`)"; "Must match the parent directory name". |
| `description` | Required. "Must be 1-1024 characters". |
| Optional fields | `license`; `compatibility` ("Must be 1-500 characters if provided"); `metadata` ("A map from string keys to string values"); `allowed-tools` ("A space-separated string of tools that are pre-approved to run. Experimental"). |
| Body | "There are no format restrictions." Recommended: "Keep your main `SKILL.md` under 500 lines", instructions "< 5000 tokens recommended". |
| Nesting | The specification does not say a skill folder may hold another skill. The client guide says to look, within each skills directory, for "**subdirectories containing a file named exactly `SKILL.md`**", and for whole-tree scans to "Set reasonable bounds (e.g., max depth of 4-6 levels, max 2000 directories)". File references should be kept "one level deep from `SKILL.md`". |
| Collisions | Client guide: "project-level skills override user-level skills" is called "The universal convention across existing implementations". Claude Code documents the opposite (below), so Tervin states no precedence of its own. |
| Trust | Client guide: "Consider gating project-level skill loading on a trust check", because a cloned repository "may be untrusted". |
| Lenient parsing | Client guide: warn on a name that does not match its folder or is over 64 characters and load anyway; skip a skill whose description is missing or whose YAML is unparseable. |

**What T006 takes from this.** Tervin parses `name` and `description` and keeps the rest of the
frontmatter as text, shown and not interpreted. It holds `description` to the
specification's rule, and `name` to a rule of its own that is **narrower than the specification**:
`a-z`, `0-9` and single hyphens, where the specification allows Unicode lowercase letters and the
reference validator (`skills-ref`) accepts `café`. A `name` is what Tervin would write into a
prompt line (US3), so a name outside Tervin's rule is a problem, offered nowhere, whose sentence
says the rule is Tervin's. A host may still load such a folder; the problem
row says so. A skill folder is a direct child of a skills directory, as every host page below
draws it; a deeper `SKILL.md` is not looked for.

## T002: per host

| Host (Tervin runtime id) | Skill directories, as documented | Same name in two places | Does its stream report skills |
|---|---|---|---|
| Claude Code (`claude-code`) | Personal `~/.claude/skills/<skill-name>/SKILL.md`; project `.claude/skills/<skill-name>/SKILL.md`, "in the directory where you start it and in every parent directory up to the repository root"; nested `<subdir>/.claude/skills/` (loaded when Claude works on files there); `--add-dir` directories; enterprise under the managed settings directory; plugins `<plugin>/skills/<skill-name>/SKILL.md`; skills synced from claude.ai into `~/.claude/skills/synced/`. A skill folder "can be a symlink to a directory elsewhere on disk". | "Enterprise over personal, and personal over project." Plugin skills are namespaced `/plugin-name:skill-name`, so both load. | Yes, as discovery: "Near the start of the stream, the SDK yields a system message with subtype `init`. Check its `skills` array to confirm your skills loaded". "The array lists user-invocable skills only." Use of a skill is a `Skill` tool call. |
| Codex (`codex`) | `$CWD/.agents/skills`, each parent up to `$REPO_ROOT/.agents/skills`; `$HOME/.agents/skills`; `/etc/codex/skills`; bundled. Follows symlinked skill folders. | "If two skills share the same `name`, Codex doesn't merge them; both can appear in skill selectors." | The app-server has `skills/list` (per `cwd`) and a `skills/changed` notification. |
| Gemini CLI over ACP (`gemini-acp`) | User `~/.gemini/skills/` or `~/.agents/skills/`; workspace `.gemini/skills/` or `.agents/skills/`; extension skills; built-in. | Precedence lowest to highest: built-in, extension, user, workspace; "Within the same tier ... the `.agents/skills/` alias takes precedence over the `.gemini/skills/` directory." | Activation is an `activate_skill` tool call behind a confirmation prompt. Whether the ACP stream carries a skill list: not confirmed. |
| GitHub Copilot CLI over ACP (`copilot-acp`) | Project `.github/skills`, `.claude/skills` or `.agents/skills`; personal `~/.copilot/skills` or `~/.agents/skills`; `/skills add` adds a location. | Not confirmed: neither page states one. | Not confirmed. |
| Muse (`muse`), model endpoints, the generic terminal agents | Not confirmed. No page was found that documents a skill directory for them. | Not confirmed. | Not confirmed. |

Sources, each read 2026-11-19:

- Claude Code: <https://code.claude.com/docs/en/skills> ("Choose where skills load", "Resolve
  skills that share a name", the frontmatter reference) and
  <https://code.claude.com/docs/en/agent-sdk/skills> ("Confirm skills loaded").
- Codex: <https://developers.openai.com/codex/skills> (served from
  `learn.chatgpt.com/docs/build-skills`, "Where Codex loads local skills") and
  <https://developers.openai.com/codex/app-server> (served from `learn.chatgpt.com/docs/app-server`,
  "Skills").
- Gemini CLI: <https://geminicli.com/docs/cli/skills> ("Discovery tiers", "Precedence and aliases").
- GitHub Copilot: <https://docs.github.com/en/copilot/concepts/agents/about-agent-skills> and
  <https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills>.

Two facts from these pages that the interface has to carry:

- Claude Code: "Claude Code applies a project skill's `allowed-tools` even in a `-p` run in a folder
  you've never trusted. A skill can grant itself broad tool access". This is why the raw
  frontmatter, `allowed-tools` included, is shown on every row.
- Claude Code also reads `name` as optional ("Defaults to the directory name") and `description`
  as recommended. A folder Tervin lists as a problem can still be loaded by Claude Code; the problem
  row says so rather than implying the host will refuse it.

### Observed: Codex 0.169.0, `skills/list`

`codex app-server` over a real pipe, `initialize`, then `skills/list` with `cwds` naming a fresh
git repository holding `.agents/skills/tervin-probe/SKILL.md` and
`.claude/skills/claude-only-probe/SKILL.md`, `forceReload: true`. A second run set `HOME` and
`CODEX_HOME` to a temporary directory holding `.agents/skills/home-agents-probe/`,
`.codex/skills/codex-home-probe/` and `.claude/skills/home-claude-probe/`.

- Reported: `tervin-probe` (`scope: "repo"`), `home-agents-probe` and `codex-home-probe` (`scope:
  "user"`), and five bundled skills (`scope: "system"`) that Codex materialised under
  `$CODEX_HOME/skills/.system/`.
- Not reported: `claude-only-probe` and `home-claude-probe`. Codex does not read `.claude/skills`
  in either place.
- `$CODEX_HOME/skills` (default `~/.codex/skills`) is read as user scope. The skills page's table
  does not list it; the bundled `skill-installer`'s own description says it installs "into
  `$CODEX_HOME/skills`". Tervin's row for Codex cites this observation for that directory, and does
  not follow a `CODEX_HOME` a profile sets: it reads `~/.codex/skills`.
- Tervin does not call `skills/list` today. Doing so would let the Codex row move from "found in a
  directory the host reads" to "reported by the host"; that is T035, deferred.

### Observed: Claude Code 2.1.328, the init event

`a_project_skill_tervin_finds_is_in_the_real_claude_init_skills`, in
`crates/agent-runtime/tests/skill_discovery.rs`, behind `TERVIN_LIVE_CLAUDE=1`, run once on
2026-11-19: a fresh project holding `.claude/skills/tervin-probe/` and
`.agents/skills/agents-only-probe/`, `claude -p "Use the tervin-probe skill, then reply with one
word." --output-format stream-json --verbose --model haiku`.

- The init event's `skills` array held `tervin-probe` and not `agents-only-probe`. Claude Code
  2.1.328 reads the project's `.claude/skills` and not its `.agents/skills`, as the table says.
- The same array held 61 other names: bundled skills (`code-review`, `simplify`, ...) and plugin
  skills namespaced `plugin:skill`. The host reports more than Tervin searches.
- The stream carried a `Skill` tool call naming `tervin-probe`. One prompt that named the skill,
  on one model, made the host load it. That is one observation, not a property of every model or
  prompt, and it is of `claude -p` with the name in the user's prompt, not of a launch line Tervin
  composes (T019 is blocked).
- Tervin's Claude adapter does not read the init array today (T014).

## What was not read or not observed

- Claude Code's enterprise directory, nested project directories, `--add-dir` directories and
  plugin skills: documented, and not scanned by Tervin. Plugin skills are spec 004's (plugin
  bundles), and which plugin is enabled lives in settings Tervin would have to interpret.
- Codex's `/etc/codex/skills` and Gemini's extension skills: documented, not scanned.
- Parent directories up to the repository root (Claude Code, Codex): documented, not scanned.
  Tervin reads the project root it was opened on.
- Whether naming a skill in a prompt makes a host load it: observed once for Claude Code (above),
  for no other host. The launch line Tervin would compose is blocked (tasks.md T019).
- Gemini CLI and Copilot CLI were not on this machine's PATH on 2026-11-19, so neither row was
  observed; both are from documentation alone.
