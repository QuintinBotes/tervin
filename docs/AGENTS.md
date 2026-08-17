# Working with agents in Tervin

A practical guide to the part that is genuinely different from other terminals.

> **In development.** Tervin has not been released and its local data formats are not
> stable. This document describes the code as it stands, including the parts that are
> deliberately incomplete. See the [status notice](../README.md#status) in the README.

## Which runtime to pick

| You want | Use | Why |
| --- | --- | --- |
| The strongest permission gate | **an ACP agent** | The agent blocks waiting for Tervin's answer. Deny actually denies. |
| Claude Code's own features: hooks, plugins, subagents, skills | **Claude Code (direct)** | Its full feature set, plus a hook-based gate that can refuse actions. |
| Nothing leaving your machine | **a local model** | LM Studio, Ollama, vLLM, llama.cpp. Answers about your work; cannot act. |
| An agent Tervin has never heard of | **Settings › Agents › Add an ACP agent** | Any ACP-speaking command becomes a full structured integration. |
| Structured reading of Codex | **Codex** | `codex exec --json` is real JSONL: messages, commands, file changes and token counts arrive as data. Read-only: see below. |
| A tool with no protocol at all | **a managed pane** | Full terminal fidelity, no structured events, and the Bridge panel says so. |

## Codex

Offered as a profile when `codex` is on PATH, under Settings › Agents. The offer states
what Tervin can and cannot do with it *before* you accept, rather than after.

## Codex, and what it cannot do

`codex exec --json` prints structured JSONL, so Tervin reads every message, command, file
change and token count as data rather than scraping a screen. That makes it a strong
integration for *reading*.

It is not steerable. `codex exec` is one non-interactive turn: there is no channel to send
a follow-up down, and no permission request to answer, because the sandbox and approval
policy are fixed by the flags it launched with. So **Tervin Rules cannot gate Codex**, and
the capability strip says so rather than showing an approval control that would never fire.

Each turn is a separate process: the first is `codex exec`, every follow-up is
`codex exec resume <thread_id>`. The conversation continues because Codex keeps its own
context: nothing is held open in between, which is why multi-turn is reported as partial
rather than supported.

That gap is why the composer asks whether a session *accepts input* rather than whether a
process is alive. On Codex nothing is alive between turns, and a composer reading liveness
started a new Thread for every prompt after the first. While a turn is running the Send
button is disabled and shows the runtime's own reason for refusing, so the one-turn limit
is read before it is met rather than met as a protocol error.

**Tervin never passes `--dangerously-bypass-approvals-and-sandbox`.** Codex's own sandbox
is the only thing between an agent and your filesystem here, since Tervin has no gate of
its own to put in its place. Disabling it to make the integration look smoother would be
trading your safety for our convenience.

Three things the adapter is deliberately careful about:

- **Codex's `exitCode` is nullable in its own schema.** When it reports one, the Block
  shows it. When it does not, the Block keeps the outcome and shows no number rather than
  inventing one.
- **A declined command is a refusal, not a failure.** Codex's sandbox or approval policy
  stopped it, so it never ran, and the event credits Codex, not Tervin Rules, because
  claiming Tervin's gate fired when it did not would be the worst kind of wrong.

## Agents you start yourself

You do not have to launch an agent from Tervin for Tervin to know about it. Open a
pane, type `claude`, and a Thread appears: titled after your first prompt, showing
the replies, tool calls and file changes, and searchable in History › Prompts
afterwards.

This works because Claude Code announces its own lifecycle over an escape sequence
(`OSC 777;notify;warp://cli-agent`) and, when a turn ends, points at the session's
transcript on disk. Tervin reads the sequence agents already emit and the file they
already write. Nothing to configure, and no plugin to install.

**An observed session is read-only.** Tervin has no channel to a process it did not
spawn, so it cannot send a prompt, answer a permission request, or cancel a turn, and
the Thread shows an explanation instead of a composer rather than a text box that
silently does nothing. Type in the pane itself.

Two consequences worth knowing:

- **Tervin Rules do not gate an agent you started yourself.** The hook gate is
  installed by Tervin when *it* launches Claude Code (see below). A session you start
  by hand uses whatever settings you have configured, and Tervin only records what
  happened. If you want the gate, launch from the Agents surface.
- **Only the interactive TUI announces itself.** `claude -p 'something'` in a pane
  produces a Block like any other command, not a Thread.

Any agent that adopts the same envelope is picked up the same way; nothing in the
handling is specific to Claude Code beyond the names it reports.

## Multiple accounts

Tervin launches agents as direct child processes, so a shell alias cannot be used:
an alias exists only inside an interactive shell. Profiles do the same job explicitly.

A profile sets the binary, arguments, and environment. Crucially, **a profile fully
determines which account runs**: account-selecting variables it does not set are
*removed* from the child's environment, so an ambient `CLAUDE_CONFIG_DIR` cannot decide
for you.

That has a consequence worth knowing:

> A profile that sets no `CLAUDE_CONFIG_DIR` runs the **default** account
> (`~/.claude`): not whichever account your shell aliases select.

If Tervin reports a 401 while `claude` works fine in your terminal, that is why.
Settings › Agents lists the profiles Tervin found from your aliases and config
directories; adopt the one you actually use and set it as the default. The error
message names the account it ran as, for exactly this reason.

Nothing is adopted automatically. Discovery reads your aliases by asking your shell to
list them, and that output is parsed, never executed, so a discovered profile is
*offered*.

**A profile records a key's name, never its value.** An alias is often the only place an
API key is written down, and a discovered profile carrying `ANTHROPIC_API_KEY=sk-…` would
be that key copied into a config file nobody decided to write. So the name is kept, the
value is dropped, and it is read from Tervin's own environment when the agent launches —
the offer says which variable it did that to, because a profile that stayed quiet about it
would look complete and then fail to authenticate. There is no vault and no Keychain
behind this: `SECURITY.md` explains why an unsigned application storing Keychain items is
a worse answer than the environment.

**First run offers the same profiles, under the same rules.** The first-run dialog's
*Bring your setup across* row lists every Claude configuration directory it found — `~/.claude` and each `~/.claude-*` —
as one profile per directory, ticked, with the directory beside it. Accepting them writes
`agents.toml` and nothing else: each profile pins its own configuration directory, and
`default_profile` is **left alone**, because adopting a work account is not the same as
choosing to run as it. Which one is the default stays a decision you make in
Settings → Agents. Nothing is applied until *Apply and continue* is pressed, unticking a
row is enough to decline it, and the key-name rule above holds identically here — a
discovered alias carrying `ANTHROPIC_API_KEY=sk-…` produces a profile naming the variable
and not the value. `cargo test -p tervin-app --test onboarding_apply` drives all of that
against throwaway home directories, including a real interactive zsh for the alias case;
`docs/MANUAL-TEST.md` §0b is the same pass over a machine that really has two accounts.

An agent the probe could not reach a conclusion about is reported as **unknown**, with the
probe's own sentence, rather than as not installed. An absence Tervin observed and a
question it could not answer are different facts, and only the first is an observation.

## Where a Thread works

**A Thread gets a git worktree of its own.** That is what lets two agents work in one
repository at once: they edit different checkouts of the same history, so neither lands
in the other's files and neither lands in yours. The checkout goes under Tervin's data
directory — `worktrees/<thread id>` — on a branch named `tervin/` plus the first eight
characters of the Thread's id, and the agent starts at the same position inside it that
you opened the project at: a project opened at `repo/crates` gives the Thread
`<worktree>/crates`.

Two consequences worth knowing before they surprise you:

> **A worktree is checked out at HEAD.** Work you have not committed is not in it. An
> agent asked about a change you have made but not committed will not find it.

> **A worktree is kept when it holds uncommitted work.** Tervin never passes
> `--force`, so git's own refusal to remove a checkout with modified or untracked files
> in it is what stands between a Thread ending and an agent's work being deleted.

The Thread panel says which of the two arrangements a Thread got, under its title, and
the Deck names the branch on the same line as the directory. Attachments are rebased
into the worktree where the same path exists there; one that does not exist in the
checkout is left pointing where it was and named in a notice, rather than being
rewritten to a path that is not there.

**Sharing your working tree is opt-in, per Thread.** Tick *Share the project directory*
in the composer before starting one. There is one honest reason to: work in progress
that is not committed, and is therefore in no worktree. It costs the guarantee above —
another Thread editing the same files will conflict — so it is asked for each time and
never remembered.

Some projects cannot have a worktree per Thread, and each case is stated on the Thread
rather than silently shared:

- the directory is not inside a git repository;
- the repository has no commits yet, where `git worktree add -b` does not fail but
  infers `--orphan` and hands back an empty directory containing none of the project;
- the directory exists in your tree but not in the last commit — untracked, or a build
  output — so a worktree cut from the repository does not contain it. Tervin undoes the
  checkout rather than starting the agent at the top of a repository it was not pointed
  at;
- git refused, in which case git's own words are the reason shown.

**Ending a Thread is a decision, and it is taken in one place.** **Interrupt** in the
Thread header stops the turn in flight and leaves the session open for the next prompt;
⌘. is the same action. **End Thread** shuts the session down and retires the worktree,
after a confirmation that says in advance what will happen to it. A clean checkout and
its branch are removed. A dirty one is kept whole — Tervin never passes `--force`, so
what stands between a Thread ending and an agent's uncommitted work being deleted is
git's own refusal — and the notice names the path, the branch and how many files are in
it, because a kept checkout nobody can name is work nobody can get back to.

**Worktrees from earlier sessions are listed, not read.** A worktree kept because it
held work outlives the process that made it, and Review names those at the top of the
surface with their branches and paths. It does not open them: the git commands accept a
checkout this process still holds for a Thread, and accepting one on the strength of its
branch name would make the shape of a path the check. Remove one with `git worktree
remove <path>` followed by `git branch -d tervin/<id>`; git refuses both if there is work
in them, which is the same refusal Tervin relies on.

## Reading the permission status

The Thread panel states who decides. There are four states and they are not
interchangeable:

**"Tervin Rules gate this Thread"**: a gate has fired. A refusal stops the action
before it runs.

**"…installed but not consulted yet"**: a gate is configured and unproven. Treat
approvals as the runtime's own until the first tool call arrives. Tervin will not claim
a gate on the strength of configuration, because a settings file that failed validation
is silently ignored.

**"Provider-native approvals"**: the runtime decides. Tervin shows what is proposed and
can stop the session, but does not gate individual actions.

**"Nothing to approve"**: a model endpoint. It cannot act.

A risk chip marked **"observed"** means Tervin classified the action but could not
prevent it. That distinction is the whole point; nothing in the interface blurs it.

### Answering from the notification banner

On macOS, an agent's held action also arrives as a banner carrying **Approve**, **Deny**
and **Open thread**, so you can answer it without bringing Tervin forward. It is the
same gate: the same Rules classification, the same audit row, the same reading of
whether the gate was real. Three things about it are worth knowing.

It approves **for that one execution**, never for the task or the workspace — the wider
scopes need the request's risk detail on screen, and a banner cannot show it. **Swiping
a banner away decides nothing**: the request stays waiting, and the notice rail says so
when you come back. And where Tervin could only observe the action, the banner reads
**Action observed** with **Acknowledge** rather than Approve, and says on the banner
that answering does not undo it.

Only an agent's request is posted. A command you typed, or one a trigger asked for, is
answered in the window you are already in. Delivery works from the built `Tervin.app`
and not from `pnpm app` — Settings → macOS states that in the row.

### Requiring a fingerprint on the serious ones

Settings → macOS → Security and system has a switch: **Touch ID for high-risk
approvals**. It is off, and turning it on puts a Touch ID prompt in front of any approval
Tervin classified **High** or **Critical** — `sudo`, a force push, a production target, a
destructive migration. It applies wherever you answer from, because the check sits in the
one decision path the sheet, the banner and the menu bar extra all run.

Nothing else changes. **Deny never asks**, so refusing an action can never be the thing
that fails. A prompt you cancel **decides nothing**: the action does not run, no audit
row is written, and the request is still waiting for you to answer it again. And a Mac
that cannot ask — nothing enrolled, or biometry locked out after too many attempts —
**refuses rather than approving**. Either way you are told where you answered from: the
approval sheet says so in the sheet, and a press on the banner or in the menu bar extra
puts one sentence on the notice rail, because there may be no sheet on screen to read.
The row in Settings carries what the machine itself reported, and the switch there is how
you turn the requirement back off.

### What the hook gate cannot do

Claude Code's hook gate **fails open**. Any exit code other than 2 is non-blocking, so
if Tervin is unreachable the action proceeds. The hook writes
`This tool call was NOT checked against Tervin Rules` to stderr rather than failing
quietly, and it appears in the agent's transcript.

Tervin also never answers `allow` through a hook: only `deny` or `defer`. Turning the
gate on can only add refusals; it can never turn something the runtime would have asked
about into something it does silently.

## Your own hooks

Tervin loads its gate with `--settings`, which *adds* settings. Your own configuration
is never read, rewritten, or overridden.

It also passes `--include-hook-events`, so your hooks become visible. A hook that
fails is named in the Thread panel with its exit code and stderr: hooks otherwise run
silently, and a broken one degrades every session with no message anywhere. A hook that
*blocks* something appears in the timeline as a denial attributed to the runtime, not
to Tervin.

## MCP

Tervin's config directory holds `mcp.json`, which uses the same `mcpServers` format every MCP client uses, so
an existing configuration can be pasted in unchanged.

These servers go to **ACP agents only**. Under ACP the client supplies MCP servers and
the agent has no config of its own: without this, an ACP agent would have none at all.
Claude Code reads its own configuration and Tervin deliberately does not add to it:
silently changing an agent's available tools is not something a terminal should do.

Set `"disabled": true` to turn a server off without losing its configuration.

Editing `mcp.json` needs no relaunch, and needs no reload either: every ACP session reads
the file as it starts, so a change is in force for the next session. What Tervin adds by
watching it is *when you find out it is broken* — a file that stops parsing is reported at
the save, rather than by a session an hour later that turns out to have no tools. It does
not change a session already running.

`agents.toml` is the other half and behaves differently, because Tervin holds it in memory:
an edit replaces the profile list while Tervin runs. A file that does not parse is reported
and the profiles already loaded stay in use — a half-typed line never costs you your
configuration.

## Handing work between agents

**Hand off** on a Thread turns its recorded work into a briefing another agent can
read: the task, the plan, files touched, commands and exit codes, tests, open problems,
and anything that was refused.

It loads into the composer rather than sending. Pick who receives it, read it, edit it:
nothing is shared until you submit.

What a bundle leaves out, and says it left out:

- **Reasoning traces**, because a receiving model reads a predecessor's thinking as
  established fact.
- **Full command output**: bounded excerpts only.
- **Everything not in the event stream.** No scrollback, no file contents, no
  environment.

A handoff taken from a Thread that is still working says so: *"It was still working
(editing) when this handoff was taken, so its changes may be incomplete."*

## What an agent can reach

Under ACP, Tervin hosts the agent's filesystem and command work, which is what makes
the gate cover them:

- `fs/read_text_file` and `fs/write_text_file` are confined to the session's project
  root, enforced **after** symlink resolution: a link inside the project cannot reach
  outside it.
- Credential-shaped files are refused even inside the root: `.env*`, `id_rsa`,
  `id_ed25519`, `*.pem`, `*.key`, `.netrc`, `.npmrc`, `credentials`, `secret*`, and
  others. If one is genuinely needed, attach it explicitly: the decision stays yours.
- `terminal/*` commands go through Tervin Rules first, are spawned directly rather than
  through a shell, and are killed when the session ends.

## Attachments

Nothing reaches a provider that you did not attach. Attach a Block, a diff, a
selection, or a file with `@path` in the composer. Every attachment appears in the
timeline as `context.attached`, so the transcript records what was shared.

This holds for local endpoints too. They feel safe, which is exactly what makes the
shortcut tempting.
